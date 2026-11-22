import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsLatitude,
  IsLongitude,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { GeoService } from './geo.service';

class GeoPointDto {
  @Type(() => Number)
  @IsLatitude()
  lat!: number;

  @Type(() => Number)
  @IsLongitude()
  lng!: number;
}

class GeoSearchQueryDto {
  @IsString()
  @MaxLength(120)
  q!: string;

  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;
}

class GeoRouteDto {
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(7)
  @ValidateNested({ each: true })
  @Type(() => GeoPointDto)
  points!: GeoPointDto[];
}

@Controller('geo')
@UseGuards(AuthGuard('jwt'))
export class GeoController {
  constructor(private readonly geoService: GeoService) {}

  @Get('search')
  search(@Query() query: GeoSearchQueryDto) {
    const near =
      query.lat !== undefined && query.lng !== undefined ? { lat: query.lat, lng: query.lng } : undefined;
    return this.geoService.search(query.q, near);
  }

  @Get('reverse')
  async reverse(@Query() query: GeoPointDto) {
    return { address: await this.geoService.reverse(query.lat, query.lng) };
  }

  @Post('route')
  route(@Body() dto: GeoRouteDto) {
    return this.geoService.route(dto.points);
  }
}

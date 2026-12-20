import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '@/modules/users/user.entity';
import { Transactional } from 'typeorm-transactional';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  async findById(id: number): Promise<User | null> {
    return this.userRepository.findOne({ where: { id } });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.userRepository.findOne({ where: { email } });
  }

  @Transactional()
  async create(
    email: string,
    passwordHash: string,
    status = UserStatus.ACTIVE,
  ): Promise<User> {
    const userInstance = this.userRepository.create({
      email,
      password: passwordHash,
      status,
    });
    return this.userRepository.save(userInstance);
  }

  async save(user: User): Promise<User> {
    return this.userRepository.save(user);
  }

  async markLogin(userId: number): Promise<void> {
    await this.userRepository.update(userId, { lastLoginAt: new Date() });
  }
}
